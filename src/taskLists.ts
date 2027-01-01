import { useSyncExternalStore } from 'react'
import type { EngineId } from './ai/contract'
import { paperText, problemText } from './ai/words'
import { failed } from './plainWords'
import { planOf, type MadeTask, type TaskPlace, type TaskPlan } from './taskPlan'

// The tasks out of documents. Every customer has a list of its own, and the list keeps the place that was chosen for it.

export type TaskList = {
  place: TaskPlace
  /** What was found in the documents. */
  plan: TaskPlan | null
  /** The documents that are being read, none while they are still on their way. */
  reading: string[] | null
  /** Why nothing was found, until the person has seen it and went on. */
  problem: string
}
export type TaskLists = Readonly<Record<string, TaskList>>
/** There is something in it that nobody has added or discarded yet. */
export const listWaits = ({ plan, reading }: TaskList) => Boolean(plan || reading)
/** The customer whose documents are being read, '' for none. An engine reads for one at a time. */
export const readingFor = (lists: TaskLists) => Object.values(lists).find(({ reading }) => reading)?.place.customer ?? ''

export type TaskListStore = ReturnType<typeof createTaskLists>
/** Lives beside the screen: a list stays until it was added or discarded, also while the dialog is closed or open for another customer. */
export function createTaskLists() {
  let lists: TaskLists = {}, turn = 0
  const listeners = new Set<() => void>()
  const set = (next: TaskLists) => {
    lists = next
    listeners.forEach(tell => tell())
  }
  const store = {
    get: () => lists,
    subscribe(tell: () => void) {
      listeners.add(tell)
      return () => { listeners.delete(tell) }
    },
    /** The dialog opens for a place. Says whether the list of its customer comes back by itself: only where it belongs, so the task in HRS that was chosen for it has to be `offered`. */
    open(at: TaskPlace, offered: readonly string[]) {
      const { [at.customer]: list, ...others } = lists
      if (!list) return false
      // Without tasks there is no list. Why none were found is still to be said when nobody looked at that moment.
      if (!listWaits(list) && !list.problem) {
        set(others)
        return false
      }
      // A list that has no task in HRS yet takes the one that is chosen now.
      const place = list.place.task === null && offered.includes(at.task ?? '') ? at : list.place
      set({ ...others, [at.customer]: { ...list, place } })
      return place.task === null || offered.includes(place.task)
    },
    /** The dialog showed the list of this customer and goes on to something else. What it said about documents is old from now on. */
    leave(customer: string) { store.put(customer, () => ({ problem: '' })) },
    /** Changes the list of a customer. One that is gone meanwhile does not come back. */
    put(customer: string, change: (list: TaskList) => Partial<TaskList>) {
      const list = lists[customer]
      if (list) set({ ...lists, [customer]: { ...list, ...change(list) } })
    },
    /** Asks for documents and has them read. A second press changes nothing while that goes on. */
    async choose(engine: EngineId, place: TaskPlace) {
      if (readingFor(lists)) return
      // A new list goes where the dialog says. The cap that was typed for one task is not that of the list.
      const { customer } = place, now = ++turn, list = lists[customer] ?? { place: { ...place, cap: null }, plan: null }
      const put = (change: Partial<TaskList>) => { if (now === turn) store.put(customer, () => change) }
      set({ ...lists, [customer]: { ...list, reading: [], problem: '' } })
      try {
        const files = await window.hrs.selectIntegrationAttachments({ documents: true })
        if (!files.length || now !== turn) return
        const names = files.map(({ name }) => name)
        put({ reading: names })
        const answer = await window.hrs.ai!.plan(files.map(({ id }) => id))
        if ('paper' in answer) put({ problem: paperText(answer.paper, answer.why, engine) })
        else if ('problem' in answer) put({ problem: answer.problem === 'stopped' ? '' : `${problemText(answer.problem, engine)}.` })
        else if (answer.plan.tasks.length) put({ plan: planOf(names, answer.plan) })
        // The tasks may be in a picture that nobody could read.
        else put({ problem: `No tasks found in these documents.${answer.plan.note && ` ${answer.plan.note}`}` })
      } catch (error) {
        put({ problem: failed('The documents could not be read.', error) })
      } finally {
        put({ reading: null })
      }
    },
    stop(customer: string) {
      turn++
      store.put(customer, () => ({ reading: null }))
      void window.hrs.ai?.stopPlan().catch(() => {})
    },
    /** The tasks go. The place that was chosen for them stays on the screen. */
    discard(customer: string) { store.put(customer, ({ place }) => ({ plan: null, problem: '', place: { ...place, cap: null } })) },
    /** Another person signed in, or nobody is. */
    forget() {
      const customer = readingFor(lists)
      if (customer) store.stop(customer)
      set({})
    },
    /** For the page of a phone, which is thrown away often (keepText): the lists, and what failed `tries` have left. */
    putAside(tries: ReadonlyMap<string, MadeTask>) {
      const kept = Object.entries(lists).filter(([, list]) => listWaits(list) || list.problem)
      return kept.length || tries.size ? JSON.stringify({ lists: Object.fromEntries(kept), tries: [...tries] }) : ''
    },
    takeBack(text: string, tries: Map<string, MadeTask>) {
      try {
        const { lists: kept, tries: left } = JSON.parse(text) as { lists: Record<string, TaskList>; tries: [string, MadeTask][] }, cut = readingFor(kept)
        for (const [key, made] of left) tries.set(key, made)
        // The page that waited for the engine is gone, and nothing of the documents was kept.
        if (cut) {
          kept[cut] = { ...kept[cut], reading: null, problem: 'The documents were not read to the end. Choose them again.' }
          void window.hrs.ai?.stopPlan().catch(() => {})
        }
        set(kept)
      } catch {
        // Another version of the page has written it.
      }
    }
  }
  return store
}
export const useTaskLists = (store: TaskListStore) => useSyncExternalStore(store.subscribe, store.get)
