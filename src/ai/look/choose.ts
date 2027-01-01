import { projectNames } from '../../monthModel'
import { getSharedProjectKey } from '../../sharedProjects'
import type { Route } from '../../smartLog'
import { fold } from '../../teamView'
import type { Query } from '../contract'
import type { LookSource } from '../look'
import { findName, hasEither, type Known } from '../names'
import { given, several } from '../tables'
import type { Line, Place } from './read'

// Whom and what a question is about: the names in it, found among the customers, projects, tasks and people that are known here.

export const SELF = /^(?:me|myself|i|אני|עצמי)$/i
export type Kind = keyof Place
const KINDS: Kind[] = ['customer', 'project', 'task']
export const keyOf: Record<Kind, (place: Place) => string> = {
  customer: ({ customer }) => fold(customer),
  project: ({ customer, project }) => getSharedProjectKey(customer, project),
  task: ({ customer, project, task }) => `${getSharedProjectKey(customer, project)}\u0000${fold(task)}`
}
export const placeName = ({ customer, project }: Place, { shown }: LookSource) => projectNames(customer, project, shown).join(' / ')
/** Every customer, project and task that is known here: from the reports, and from the tasks that can be reported on. */
export function placesOf(lines: Line[], routes: Route[]) {
  const all = [...lines.filter(line => !line.kind), ...routes.map(route => ({ customer: route.customerName, project: route.projectName, task: route.name }))]
  return [...new Map(all.map(({ customer, project, task }) => { const place = { customer, project, task }; return [keyOf.task(place), place] })).values()]
}
export function knownAs(kind: Kind, places: Place[], source: LookSource): Known[] {
  const { shown, routes } = source, nicknames = new Map(kind === 'customer' ? routes.map(route => [route.customerName, given([route.alias, ...(route.learnedAliases ?? [])])]) : [])
  const first = new Map<string, Place>()
  for (const place of places) if (place[kind] && !first.has(keyOf[kind](place))) first.set(keyOf[kind](place), place)
  return Array.from(first, ([key, place]) => {
    const { customer, project, task } = place
    if (kind === 'customer') return { key, label: shown(customer), ways: [customer, shown(customer), ...(nicknames.get(customer) ?? [])] }
    if (kind === 'project') return { key, label: placeName(place, source), ways: [project], beside: [customer, shown(customer)] }
    return { key, label: task, ways: [task], beside: [project, customer, shown(customer)] }
  })
}
/** The same customers in the form in which Smart Log reads their names. */
export function routesOf(places: Place[], { shown, routes }: LookSource): Route[] {
  const nicknames = new Map(routes.map(route => [route.customerName, route.learnedAliases])), first = new Map<string, string>()
  return places.map(({ customer, project, task }) => {
    if (!first.has(fold(customer))) first.set(fold(customer), customer)
    return { id: '', taskId: 0, taskValue: '', issue: '', label: '', name: task, projectName: project, customerName: first.get(fold(customer))!, alias: shown(customer), learnedAliases: nicknames.get(customer) }
  })
}

export type Choice = {
  fits: (line: Line) => boolean
  /** What is left of all places. null: nothing was named. */
  places: Place[] | null
  /** The names for the title, and what they are. Several of them are shown one by one. */
  names: string
  kind: Kind | ''
  several: boolean
  narrowed: boolean
  /** A name fits nobody, so nothing is shown. */
  none: boolean
  notes: string[]
}
/** The customers, projects and tasks of a question. A name in the wrong list still finds its own. */
export function choose(q: Query, lines: Line[], source: LookSource): Choice {
  const said = hasEither(q.words), choice: Choice = { fits: line => said(line.comment), places: null, names: '', kind: '', several: false, narrowed: Boolean(q.words.trim()), none: false, notes: [] }
  const titles: string[] = []
  let left = placesOf(lines, source.routes)
  for (const kind of KINDS) {
    const asked = given(q[`${kind}s`]), hits: { kind: Kind; one: Known }[] = []
    if (!asked.length) continue
    for (const name of asked) {
      let as = kind, found: Known[] = [], close: Known[] = []
      for (as of [kind, ...KINDS.filter(other => other !== kind)]) {
        const got = findName(name, knownAs(as, left, source), as === 'customer' ? routesOf(left, source) : undefined)
        if (!close.length) close = got.close
        found = got.hits
        if (found.length) break
      }
      const labels = given((found.length ? found : close).map(({ label }) => label))
      if (!found.length) choice.notes.push(`"${name}" fits no ${kind}${titles.length ? ` of ${titles.join(' · ')}` : ''}.${labels.length ? ` Closest: ${several(labels)}.` : ''}`)
      else if (labels.length > 1) choice.notes.push(`"${name}" fits ${labels.length} ${as}s: ${several(labels, 5)}.`)
      hits.push(...found.map(one => ({ kind: as, one })))
    }
    if (!hits.length) return { ...choice, narrowed: true, none: true }
    left = left.filter(place => hits.some(hit => keyOf[hit.kind](place) === hit.one.key))
    const labels = given(hits.map(({ one }) => one.label))
    // "Orchid Bank / Payments" names the customer already.
    if (hits.every(hit => hit.kind === 'project')) titles.length = 0
    titles.push(several(labels))
    Object.assign(choice, { kind: hits[0].kind, several: labels.length > 1 })
  }
  if (!titles.length) return choice
  const inside = new Set(left.map(keyOf.task))
  return { ...choice, places: left, names: titles.join(' · '), narrowed: true, fits: line => !line.kind && inside.has(keyOf.task(line)) && said(line.comment) }
}
/** The people of a team question: those who are named, or everybody. */
export function persons(q: Query, team: LookSource['team']) {
  const asked = given(q.people), notes: string[] = [], who = new Set<string>()
  if (!team || !asked.length) return { people: team?.people ?? [], names: '', none: false, notes }
  const known = team.people.map(({ id, name }): Known => ({ key: id, label: name, ways: [name] }))
  for (const name of asked) {
    const { hits, close } = SELF.test(name) ? { hits: known.filter(({ key }) => key === team.self), close: [] } : findName(name, known)
    if (hits.length > 1) notes.push(`"${name}" fits ${hits.length} people: ${several(hits.map(({ label }) => label), 5)}.`)
    if (!hits.length) notes.push(`"${name}" fits nobody in the team.${close.length ? ` Closest: ${several(close.map(({ label }) => label))}.` : ''}`)
    for (const { key } of hits) who.add(key)
  }
  const people = team.people.filter(({ id }) => who.has(id))
  return { people, names: several(people.map(({ name }) => name)), none: !people.length, notes }
}
