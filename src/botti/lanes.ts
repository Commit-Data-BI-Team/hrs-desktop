import type { WorkThread } from './contract'

// The drawing beside the days of work, like the graph of a git history. Pure: the lines of the list go in, what is drawn beside each comes out.
// The newest line stands at the top. A matter keeps its lane from its newest step down to its oldest one, and from there on down to
// the step of the matter that it came out of. After that the lane is free again.

/** So many lines have room side by side. Where more matters go on at the same time, those with the fewest steps and links are dots without a line. */
export const LANES = 5
/** Days that belong together are also found by a press, but what came out of what is seen at once only here. So for a lane a link counts as much as so many steps. */
const LINK = 8
/** One line of the list. id: its matter, '' when its comment says nothing. */
export type Spot = { date: string; id: string }
/** The line of one matter. */
export type Strand = { lane: number; thread: string }
/**
 * What is drawn beside one line of the list. dot: the lane of its step, -1 for none. above, below: the lines that come in at the top and
 * that go on at the bottom. joins: those from above that turn into the dot, because their matter came out of this one.
 */
export type Beside = { dot: number; above: Strand[]; below: Strand[]; joins: Strand[] }

/** From row to row, both included. -1 and the number of rows are the edges: the matter was picked up again later, or is older than the list. */
type Span = { thread: WorkThread; steps: number; top: number; bottom: number; joins: { row: number; to: string }[] }
type Trail = { span: number; lane: number; before: Trail | null }

// First as few crossings as possible, then short curves, then the long lines on the left.
const CROSSING = 1e10, TURN = 1e5

/** How many lanes these rows need. */
export const widthOf = (rows: Beside[]) => rows.reduce((width, { dot, above, below }) => Math.max(width, dot + 1, ...[...above, ...below].map(({ lane }) => lane + 1)), 0)

/** spots: the lines of the list, newest first. */
export function lanes(spots: Spot[], threads: WorkThread[]): Beside[] {
  const places = new Map<string, number[]>(), byId = new Map(threads.map(thread => [thread.id, thread])), to = spots[0]?.date ?? '', from = spots[spots.length - 1]?.date ?? ''
  spots.forEach(({ id }, row) => { if (id) places.set(id, [...(places.get(id) ?? []), row]) })
  // Something that comes again and again is not one piece of work, so nothing connects its steps.
  const work = threads.filter(thread => !thread.series && places.has(thread.id))

  const spanOf = (thread: WorkThread, drawn: (id: string) => boolean): Span => {
    const rows = places.get(thread.id)!, oldest = rows[rows.length - 1], joins: Span['joins'] = []
    let older = thread.first < from
    if (spots[oldest].date === thread.first) for (const { id } of thread.after) {
      const origin = byId.get(id), left = origin && !origin.series && origin.steps.filter(step => step.date <= thread.first).pop()
      if (!left) continue
      const row = left.date < from || !drawn(id) ? undefined : places.get(id)?.find(row => row > oldest)
      if (row !== undefined) joins.push({ row, to: id })
      older ||= left.date < from
    }
    return { thread, steps: rows.length, joins, top: thread.last > to ? -1 : rows[0], bottom: older ? spots.length : Math.max(oldest, ...joins.map(join => join.row)) }
  }
  /** A matter with one step needs no lane, unless something came out of it. */
  const lined = (spans: Span[]) => {
    const origins = new Set(spans.flatMap(span => span.joins.map(join => join.to)))
    return spans.filter(span => span.top < span.bottom || origins.has(span.thread.id))
  }

  // Who gets a line: first those that say the most, with their steps and links, then those that took the most days.
  const wanted = lined(work.map(thread => spanOf(thread, () => true))), beside = Array.from({ length: spots.length + 2 }, () => 0), ids = new Set<string>()
  const says = new Map(wanted.map(({ thread: { id }, steps, joins }) => [id, steps + LINK * (joins.length + wanted.filter(span => span.joins.some(join => join.to === id)).length)]))
  wanted.sort(({ thread: a }, { thread: b }) => says.get(b.id)! - says.get(a.id)! || b.days - a.days || places.get(a.id)![0] - places.get(b.id)![0])
  for (const { thread, top, bottom } of wanted) {
    const along = beside.slice(top + 1, bottom + 2)
    // There has to be room beside every one of its rows.
    if (Math.max(...along) >= LANES) continue
    ids.add(thread.id)
    along.forEach((lines, i) => { beside[top + 1 + i] = lines + 1 })
  }
  const spans = lined(work.filter(thread => ids.has(thread.id)).map(thread => spanOf(thread, id => ids.has(id))))
  // Most lines stand side by side where one of them begins.
  const lane = assign(spans, Math.max(0, ...spans.map(({ top }) => spans.filter(other => other.top <= top && top <= other.bottom).length)), spots.length)

  const strands = (fits: (span: Span) => boolean): Strand[] => spans.flatMap((span, i) => (fits(span) ? { lane: lane[i], thread: span.thread.id } : []))
  const own = new Map(spans.map((span, i) => [span.thread.id, lane[i]]))
  return spots.map(({ id }, row) => {
    const above = strands(span => span.top < row && row <= span.bottom), below = strands(span => span.top <= row && row < span.bottom)
    const taken = new Set([...above, ...below].map(strand => strand.lane))
    let dot = id ? own.get(id) ?? 0 : -1
    // A dot without a line stands on the first lane that is free beside it.
    if (id && !own.has(id)) while (taken.has(dot)) dot++
    return { dot, above, below, joins: strands(span => span.joins.some(join => join.row === row)) }
  })
}

/** The lane of each span: every way to share the lanes is followed from the top to the bottom, and of those that end alike only the best goes on. */
function assign(spans: Span[], width: number, rows: number): number[] {
  type State = { at: number[]; cost: number; trail: Trail | null }
  const best = (states: State[]) => {
    const found = new Map<string, State>()
    for (const state of states) {
      const key = state.at.join(), known = found.get(key)
      if (!known || state.cost < known.cost) found.set(key, state)
    }
    return [...found.values()]
  }
  const all = spans.map((span, i) => ({ span, i })), numbers = new Map(spans.map((span, i) => [span.thread.id, i]))
  let states: State[] = [{ at: Array.from({ length: width }, () => -1), cost: 0, trail: null }]
  for (let row = -1; row <= rows; row++) {
    for (const { span, i } of all) if (span.top === row) states = states.flatMap(({ at, cost, trail }) => at.flatMap((held, lane) => (held >= 0 ? [] : {
      at: at.map((other, k) => (k === lane ? i : other)), cost: cost + lane * (span.bottom - span.top + 1), trail: { span: i, lane, before: trail }
    })))
    const turns = all.flatMap(({ span, i }) => span.joins.filter(join => join.row === row).map(join => [i, numbers.get(join.to)!]))
    if (turns.length) states = states.map(state => ({ ...state, cost: turns.reduce((cost, [out, into]) => {
      const [a, b] = [state.at.indexOf(out), state.at.indexOf(into)].sort((a, b) => a - b)
      return cost + state.at.slice(a + 1, b).filter(held => held >= 0).length * CROSSING + (b - a) * TURN
    }, state.cost) }))
    const done = new Set(all.filter(({ span }) => span.bottom === row).map(({ i }) => i))
    if (done.size) states = best(states.map(state => ({ ...state, at: state.at.map(held => (done.has(held) ? -1 : held)) })))
  }
  const lane = spans.map(() => 0)
  for (let trail = best(states)[0].trail; trail; trail = trail.before) lane[trail.span] = trail.lane
  return lane
}
