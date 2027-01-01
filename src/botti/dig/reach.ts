import type { Got } from '../../ai/look/read'
import { given } from '../../ai/tables'
import { monthTitle } from '../../monthModel'
import { fold } from '../../teamView'
import type { Sorted } from '../dig'
import type { Dig, Dimension } from '../page'
import { byTime, isNotSorted, isTimeBy, type TimeBy } from './by'
import type { Place, Reach } from './sheet'

// Whether something that is not in the rows of a table is nothing. A customer without a row had no hours, and neither had a day. But of a
// customer that nobody asked for, of a day outside of the time and of a month that did not load, a table knows nothing.

/** Each one is inside of the one before it: who asks for a project leaves out the others and their tasks. A customer is still there, because it has nothing of this project. */
const INSIDE = ['customer', 'project', 'task', 'thread', 'work'] as const
/** The title of a meeting is no comment of a report, even when both are the same words. */
export const TITLE = 'meeting\u0000'

type About = {
  /** Those of the time that the rows are about. */
  days: string[]
  got: Pick<Got, 'gone' | 'away'>[]
  /** What else is not known, in words. */
  without?: string[]
  /** What a name was found to be, in whatever list it stood. */
  named?: Dimension | ''
  sorted?: Sorted | null
  /** The matters that are known here. */
  threads?: string[]
  /** Those of the team. */
  people?: string[]
  /** Whose calendar it is: in all of its meetings, and in none of its rows. */
  self?: string
  ofMeetings?: boolean
}
export function reaching({ customers, projects, tasks, people: whom, groups }: Pick<Dig, 'customers' | 'projects' | 'tasks' | 'people' | 'groups'>, { days, got, without = [], named, sorted, threads = [], people, self, ofMeetings = false }: About): Reach {
  const names = { customer: customers, project: projects, task: tasks, person: whom }, asked = new Set<string | undefined>([named, groups.length ? sorted?.of : '', ...Object.entries(names).flatMap(([of, some]) => (given(some).length ? [of] : []))])
  const first = INSIDE.findIndex(of => asked.has(of)), times = new Map<string, Set<string>>()
  const keysOf = (ofs: TimeBy[]) => { const found = times.get(ofs.join()) ?? new Set(days.map(date => ofs.map(of => byTime(of).day!(date).key).join())); times.set(ofs.join(), found); return found }
  const isThere = ({ of, key }: Place) => {
    switch (of) {
      case 'hour': case 'kind': return true
      case 'person': return !asked.has(of) && key !== self && (people?.includes(key) ?? true)
      case 'group': return (groups.length ? groups : ['', ...(sorted?.groupOf.values() ?? [])]).some(name => (isNotSorted(name) ? '' : fold(name)) === key)
      case 'thread': return first < 0 && threads.includes(key)
      case 'work': return first < 0 && key.startsWith(TITLE) === ofMeetings
      case 'customer': case 'project': case 'task': return first < 0 || INSIDE.indexOf(of) < first
      default: return false
    }
  }
  return {
    gone: given([...got.flatMap(({ gone, away }) => [...gone.map(monthTitle), ...away]), ...without]),
    knows(places) {
      // A day says in which week it is. Two other times say together which days are meant: the Sundays of one month.
      const all = places.flatMap(({ of, key }) => (isTimeBy(of) ? [{ of, key }] : [])), day = all.find(({ of }) => of === 'day'), when = day ? [day] : all
      return places.every(place => isTimeBy(place.of) || isThere(place)) && (!when.length || keysOf(when.map(({ of }) => of)).has(when.map(({ key }) => key).join()))
    }
  }
}
