import { roomIn } from '../letters'
import { amountOf, isAmount, isTime } from '../values'
import { detailsOf, fieldAt, groupsOf, type Given } from './cast'
import { uncut } from './clear'
import { drawn, formOf, isRanking, quiet, sound } from './forms'
import type { Space } from './measure'
import { mirrored } from './mirror'
import { asOne, panelsOf } from './panels'
import type { Look, Plot } from './plot'

/**
 * From what an engine asked for to a chart in this width: one of them, or a small one for each value of a field. all: also what is left out at
 * first. grow: so many px more than usual for a chart that stands upright. isRtl: for a page from right to left. Time goes from left to right also there, so what has a time in it stays as it is.
 */
export function layOut(asked: Given, { wide, look, all, isRtl = false, grow = 0 }: { wide: number; look: Look; all: boolean; isRtl?: boolean; grow?: number }): Plot {
  const space: Space = { wide, look, all, small: false, grow }, plot = forward(asked, space)
  // What somebody opened can be closed again.
  if (all) plot.more = forward(asked, { ...space, all: false }).more
  plot.words = plot.words.map(word => uncut(word, look))
  return isRtl && !plot.isTimed ? mirrored(plot, wide) : plot
}
/** Who wants to see all of it wants the others one by one as well. Of ranked days nobody asked for the others. */
function opened(given: Given, rows: number[], all: boolean): Given {
  const isRanked = isRanking(given, rows)
  return { ...given, isRanked, view: all && !isRanked ? { ...given.view, top: 0 } : given.view }
}
/**
 * Below the chart a line of words for the rows that no mark stands for, because nobody knows their day or their amount, or because it is
 * nothing. Whoever presses it sees their reports. A table by two things has a row for every pair, and one that never happened is not missing.
 */
function withLost(plot: Plot, given: Given, rows: number[], { wide, look }: Space): Plot {
  // As long as there is more to show, that is what the chart says.
  if (plot.empty || plot.more) return plot
  const { data: { fields, rows: cells }, view: { layers, facet } } = given, asked = [...layers.flatMap(({ x, y, x2, color, size }) => [x, y, x2, size, color]), facet].map(name => fieldAt(given.data, name)).filter(at => at >= 0)
  const isNone = (row: number, at: number) => { const cell = cells[row][at] ?? ''; return cell === '' || (isAmount(fields[at]) && !Number(cell)) }
  const measured = asked.filter(at => isAmount(fields[at])), amounts = measured.length ? measured : [...fields.keys()].filter(at => isAmount(fields[at]))
  const isPairOnly = (row: number) => given.data.behind?.[row]?.length === 0 && amounts.length > 0 && amounts.every(at => amountOf(cells[row][at] ?? null) === 0) && asked.every(at => isAmount(fields[at]) || !isNone(row, at))
  // Of ranked days nobody asked for the others, only for those that have no place among them.
  const there = new Set(plot.spots.flatMap(({ rows }) => rows)), lost = rows.filter(row => !there.has(row) && !isPairOnly(row) && (!given.isRanked || asked.some(at => !isAmount(fields[at]) && isNone(row, at))))
  if (!lost.length) return plot
  const none = [...asked, ...fields.keys()].find(at => lost.every(row => isNone(row, at))), roomOf = roomIn(look)
  const text = `Not drawn: ${lost.length} ${lost.length > 1 ? 'rows' : 'row'}${none === undefined ? '' : ` without ${fields[none].name}`}`
  const lines = text.split(' ').reduce<string[]>((all, word) => { const line = all.length ? `${all[all.length - 1]} ${word}` : word; return all.length && roomOf(line, look.small) <= wide ? [...all.slice(0, -1), line] : [...all, word] }, []), top = plot.high + 6, box = { x: 0, y: top, wide: Math.min(wide, Math.ceil(Math.max(...lines.map(line => roomOf(line, look.small))))), high: lines.length * 15 }
  return {
    ...plot, high: top + box.high, words: [...plot.words, ...lines.map((line, i) => ({ key: `lost ${i}`, text: line, x: 0, y: top + i * 15 + 8, wide, look: 'small' as const }))],
    spots: [...plot.spots, { key: 'lost', at: '', of: '', rows: lost, fields: [], title: text, said: text, part: '', box, hit: box, place: [0, 1e6], tip: { value: '', name: text, parts: [], more: detailsOf(given, lost, none === undefined ? [] : [none], 3) } }]
  }
}
function forward(asked: Given, space: Space): Plot {
  const { data } = asked, rows = data.rows.map((_, i) => i)
  if (!rows.length) return quiet('Nothing to show.')
  const whole = sound(asked, rows, space.wide), given = opened(whole, rows, space.all), { view: { facet, layers: [first] } } = given, at = fieldAt(data, facet), form = formOf(given)
  // A chart for each customer, with a line for each customer in it: one chart has all of these lines.
  const isAxis = form !== 'whole' && form !== 'tiles' && [first?.x, first?.y].some(name => name !== undefined && fieldAt(data, name) === at), groups = at < 0 || isAxis ? [] : groupsOf(given, rows, at)
  if (groups.length < 2) return withLost(drawn(given, rows, space), given, rows, space)
  // Bars are ranked when nobody says how. A time that takes their place is not.
  const one = asOne(whole, rows, groups), sort = one && isTime(data.fields[at]) ? asked.view.sort : one?.sort ?? '', final = one ? opened({ ...whole, view: { ...one, sort } }, rows, space.all) : given
  return withLost(one ? drawn(final, rows, space) : panelsOf(final, rows, at, groups, space), final, rows, space)
}
