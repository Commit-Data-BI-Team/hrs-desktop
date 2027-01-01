import { scaleFor, type Scale } from '../scale'
import type { Field } from '../page'
import { isAmount, isDate, isTime } from '../values'
import { amountIn, COLOURS, fieldAt, frameOf, groupsOf, isMoments, rolesOf, splitOf, type Frame, type Given, type Group, type Roles } from './cast'
import { cellsOf, turned } from './cells'
import { columnsFit, columnsOf } from './columns'
import { dotsOf, isPair } from './dots'
import { figureOf } from './figure'
import { flowOf } from './flow'
import type { Space } from './measure'
import { momentsOf } from './moments'
import { wholeOf } from './parts'
import { NOTHING, type Look, type Plot } from './plot'
import { rowsOf } from './rows'
import { spansOf } from './spans'
import { tilesOf } from './tiles'

// One chart. The form follows from the fields, and what would be a bad chart becomes the nearest good one: a pie of minus hours becomes bars,
// columns with long names lie down, a line with one point is a number.

export const quiet = (empty: string): Plot => ({ ...NOTHING, empty })
const ALL_ZERO = 'Everything here is zero.', UNKNOWN = 'Nothing is known here.'
/** More names than these beside each other, or more days than these under each other, are hard to read. */
const SIDES = 4, DAYS = 12, ACROSS = 12
const isCourse = (mark?: string) => mark === 'line' || mark === 'area'
/** Whether the bars go to the right. Many days stand better beside each other, and a line always goes on from left to right. */
const goesRight = (frame: Frame, right: boolean, wide: number, look: Look, isCrossed: boolean) => frame.cuts.every(({ mark }) => !isCourse(mark)) && (frame.isListed || (right ? !(isDate(frame.base ?? undefined) && frame.places.length > DAYS) : !columnsFit(frame, wide, look, isCrossed)))
/**
 * Whether its times are ranked as names are: my five longest days. That is so when the most come first and the times stand under each other, or
 * when only some of them are asked for. Where the times have colours in them, that number is for the colours, and small charts keep one order.
 */
export function isRanking(given: Given, rows: number[]): boolean {
  const { data, view: { sort, top, facet, layers } } = given
  if ((sort !== 'most' && sort !== 'least') || !layers.length || formOf(given) !== 'along' || layers.some(({ mark }) => isCourse(mark))) return false
  const { across, layers: [{ base, color }] } = rolesOf(layers, data), isSome = top > 0 && top < new Set(rows.map(row => data.rows[row][base])).size
  return isTime(data.fields[base]) && (across ? isSome || fieldAt(data, facet) < 0 : isSome && (color < 0 || color === base))
}

/** Which field does what. Names and amounts are taken from where they were written, also when that is not where this mark looks for them first. */
export function partsPlayed({ view: { layers: [first] }, data }: Given) {
  const at = { x: fieldAt(data, first?.x ?? ''), y: fieldAt(data, first?.y ?? ''), to: fieldAt(data, first?.x2 ?? ''), color: fieldAt(data, first?.color ?? ''), size: fieldAt(data, first?.size ?? ''), label: fieldAt(data, first?.label ?? '') }
  const isName = (one: number) => one >= 0 && !isAmount(data.fields[one]), named = (...order: number[]) => order.find(isName) ?? -1, amount = (...order: number[]) => order.find(one => isAmount(data.fields[one])) ?? data.fields.findIndex(isAmount)
  return { ...at, isName, named, amount }
}
/** The parts of a whole: which names they have, what they belong to, and how much they are. */
export function wholePlayed(given: Given) {
  const { x, y, color, size, label, isName, named, amount } = partsPlayed(given), isTile = given.view.layers[0]?.mark === 'tile'
  const name = isTile && isName(x) && isName(color) ? color : isTile ? named(label, color, y, x) : named(color, x, y, label)
  return { name, group: isTile ? [x, color, y].find(one => isName(one) && one !== name) ?? -1 : -1, value: amount(size, color, y, x, label) }
}

/** Bars to the right for names, columns for a time: the form that is right for nearly everything. */
function asBars(given: Given, base: number, value: number, color = -1): Given {
  const { view, data: { fields } } = given, name = (at: number) => fields[at]?.name ?? '', isUp = isTime(fields[base])
  return { ...given, view: { ...view, sort: view.sort || (isUp ? '' : 'most'), lines: [], layers: [{ mark: 'bar', x: name(isUp ? base : value), y: name(isUp ? value : base), x2: '', color: name(color), size: '', label: '', stack: '' }] } }
}
/** What cannot be drawn as it was asked for, or would say nothing that way, is drawn as bars. */
export function sound(given: Given, rows: number[], wide: number): Given {
  const { data: { fields }, adds, view: { layers: [first] } } = given, mark = first?.mark, { x, y, color, size, label, isName, named, amount } = partsPlayed(given), isBelow = (value: number) => value >= 0 && rows.some(row => (amountIn(given, [row], value).value ?? 0) < 0)
  /** A grid of names. Beside each other only a few have room, below each other all of them. Many of what adds up become one, others change their side, and many on both sides are no grid. */
  const inReach = (x: number, y: number, value: number): Given => {
    const isMany = (at: number) => groupsOf(given, rows, at).length > ACROSS, name = (at: number) => fields[at].name
    if ([x, y].some(at => isTime(fields[at])) || value < 0 || adds[value] || !isMany(x)) return given
    return isMany(y) ? asBars(given, y, value, x) : { ...given, view: { ...given.view, layers: given.view.layers.map(layer => ({ ...layer, x: name(y), y: name(x) })) } }
  }
  if (mark === 'pie' || mark === 'ring' || mark === 'tile') {
    const { name, group, value } = wholePlayed(given), count = name < 0 ? 0 : groupsOf(given, rows, name).length
    // Only amounts that add up to a whole can be parts of it, and more than a few times are no parts but a course.
    const isWhole = name >= 0 && !isBelow(value) && (value < 0 || adds[value] || rows.length < 2) && (mark === 'tile' ? count > 1 || group >= 0 : !isTime(fields[name]) || count <= COLOURS + 1)
    return isWhole ? given : asBars(given, name, value)
  }
  if (mark === 'cell') {
    const across = isName(x) ? x : -1, down = isName(y) ? y : -1, isGrid = across >= 0 && down >= 0 && across !== down, one = Math.max(across, down), value = amount(color, size, label, x, y)
    if (!isBelow(value)) return isGrid ? inReach(x, y, value) : fields[one]?.kind === 'day' ? given : asBars(given, one, value)
    // The weakest square is nothing, so what is less than that has none.
    const [first] = turned(fields, across, down), base = !isGrid ? one : isTime(fields[first]) ? first : down
    return asBars(given, base, value, isGrid ? across + down - base : -1)
  }
  if (isMoments(mark, fields[x], fields[y])) return inReach(x, y, [size, color, label].find(at => isAmount(fields[at])) ?? -1)
  if (mark !== 'flow') return given
  // In half a card two columns of names touch each other. What goes from one side to the other is there once, so it can be added up.
  // Names beyond the largest few are one, but every time stands for itself, and no more of them than these have room below each other.
  const value = amount(size, color, label), isFlow = isName(x) && isName(y) && x !== y, long = isFlow ? [x, y].find(at => isTime(fields[at]) && groupsOf(given, rows, at).length > DAYS) : undefined, base = long ?? named(x, y, color, label)
  return isFlow && long === undefined && wide >= 240 && !isBelow(value) && (value < 0 || adds[value]) ? given : asBars(given, base, value, isFlow ? x + y - base : isName(y) && y !== base ? y : -1)
}
/** along: amounts along an axis, for each name or over a time. */
export type Form = 'whole' | 'tiles' | 'cells' | 'flow' | 'spans' | 'moments' | 'dots' | 'along'
export function formOf(given: Given): Form {
  const { data: { fields }, view: { layers: [first] } } = given, mark = first?.mark, { x, y, to } = partsPlayed(given), isPlace = (one: number) => isDate(fields[one]) || fields[one]?.kind === 'time'
  if (mark === 'pie' || mark === 'ring') return 'whole'
  if (mark === 'tile') return 'tiles'
  if (mark === 'cell') return 'cells'
  if (mark === 'flow') return 'flow'
  if ((mark === 'span' || (mark === 'bar' && to >= 0)) && isPlace(x) && (to < 0 || isPlace(to))) return 'spans'
  if (isMoments(mark, fields[x], fields[y])) return 'moments'
  return mark === 'dot' && isPair(fields[x], fields[y]) ? 'dots' : 'along'
}
/** What the small charts have in common. right: their bars go to the right. */
export type Shared = { frame?: Frame; right?: boolean; scale?: Scale; known?: Group[] }

/** The amounts that its marks and its colours show, for whoever wants to know what they are made of. */
const showing = (plot: Plot, ...fields: number[]): Plot => { const own = fields.filter(at => at >= 0); return { ...plot, spots: plot.spots.map(spot => ({ fields: own, ...spot })), keys: plot.keys.map(key => ({ fields: own, ...key })) } }
/** One chart, out of what can be drawn. */
export function drawn(given: Given, rows: number[], space: Space, shared: Shared = {}): Plot {
  const { data: { fields }, view } = given, [first] = view.layers, { x, y, to, color, size, label, isName, named, amount } = partsPlayed(given), { name, group, value } = wholePlayed(given)
  switch (formOf(given)) {
    case 'whole': return showing(wholeOf(given, rows, { size: value, color: name, form: first.mark === 'ring' ? 'ring' : 'pie' }, space, shared.known), value)
    case 'tiles': return showing(tilesOf(given, rows, { size: value, name, group }, space), value)
    case 'cells': return showing(cellsOf(given, rows, { x: isName(x) ? x : -1, y: isName(y) && y !== x ? y : -1, value: amount(color, size, label, x, y), label }, space), amount(color, size, label, x, y))
    case 'flow': return showing(flowOf(given, rows, { from: x, to: y, size: amount(size, color, label), color }, space), amount(size, color, label))
    case 'spans': return showing(spansOf(given, rows, { from: x, to: to < 0 ? x : to, name: named(y, label), color: isName(color) ? color : -1, label, size: amount(size, label) }, space), amount(size, label))
    case 'moments': return showing(momentsOf(given, rows, { x, y, size: [size, color, label].find(at => isAmount(fields[at])) ?? -1, color: isName(color) ? color : -1, label, isStroke: first.mark === 'tick' }, space), [size, color, label].find(at => isAmount(fields[at])) ?? -1)
    case 'dots': return showing(dotsOf(given, rows, { x, y, size: isAmount(fields[size]) ? size : isAmount(fields[color]) ? color : -1, color: isName(color) ? color : -1, name: isName(label) ? label : isName(color) ? color : fields.findIndex((_, at) => isName(at)) }, space), x, y, isAmount(fields[size]) ? size : isAmount(fields[color]) ? color : -1)
  }
  const { layers, across } = rolesOf(view.layers.length ? view.layers : [{ mark: 'bar', x: '', y: '', x2: '', color: '', size: '', label: '', stack: '' }], given.data)
  if (!shared.frame) return alongTwo(given, rows, layers, across, space)
  const frame = frameOf(given, { roles: layers, rows, whole: shared.frame })
  return frame.cuts.some(({ amounts }) => amounts.some(own => own.some(({ value }) => value !== null))) ? (shared.right ? rowsOf : columnsOf)(given, frame, { ...space, scale: shared.scale }) : quiet(UNKNOWN)
}

/**
 * The frame as it is drawn in this width, and whether its bars go to the right. Too many beside each other lie on each other instead, or are dots
 * in one line where they cannot be added up. Half a year of days, which would be columns of two pixels, is told by its weeks.
 */
export function settled(given: Given, asked: Roles[], rows: number[], across: boolean, { wide, look }: Space, isForAll = false): { frame: Frame; right: boolean } {
  const { data, adds, view } = given, isSum = asked.every(({ value }) => value < 0 || adds[value]), isLined = asked.some(({ mark }) => isCourse(mark))
  let roles = asked, frame = frameOf(given, { roles, rows, isForAll })
  // A few days out of three months are a list of these days, and not ninety lines of which most are empty.
  const listed = across && !isLined && isDate(frame.base ?? undefined) && frame.places.length > DAYS && frame.places.filter(({ rows }) => rows.length).length <= DAYS
  if (listed) frame = frameOf(given, { roles, rows, listed, isForAll })
  const right = goesRight(frame, across, wide, look, view.lines.length > 0), most = Math.min(wide < 240 ? 3 : SIDES, right ? SIDES : (wide - 40) / frame.places.length / 4)
  if (roles.length === 1 && frame.cuts.some(({ mark, stack, series }) => mark === 'bar' && stack === 'side' && series.length > Math.max(1, most))) {
    roles = asked.map(role => (isSum ? { ...role, stack: 'stack' } : { ...role, mark: 'dot' }))
    frame = frameOf(given, { roles, rows, listed, isForAll })
  }
  if (!right && isSum && data.fields[roles[0].base]?.kind === 'day' && roles.every(({ mark }) => mark === 'bar') && !view.lines.length && (wide - 40) / frame.places.length < 3) frame = frameOf(given, { roles, rows, weekly: true, isForAll })
  return { frame, right }
}
export const scaleOver = (field: Field, low: number, high: number, right: boolean, solid = true): Scale => (right ? { from: low, to: high, lines: [] } : scaleFor(field, low, high, 2, solid))

function alongTwo(given: Given, rows: number[], asked: Roles[], across: boolean, space: Space): Plot {
  const { data, adds, view } = given, [{ base: at, color, value: size }] = asked
  let form = settled(given, asked, rows, across, space)
  const { frame } = form, values = frame.cuts.flatMap(({ amounts }) => amounts.flatMap(places => places.flatMap(({ value }) => value ?? [])))
  if (!values.length) return quiet(UNKNOWN)
  if (values.every(value => !value)) return quiet(ALL_ZERO)
  // What all of it is made of: one long bar, and a bar for each part where one of them is below zero or they cannot be added up.
  const madeOf = (color: number, rows: number[]): Plot => {
    if (size < 0 || (adds[size] && groupsOf(given, rows, color).every(one => (amountIn(given, one.rows, size).value ?? 0) >= 0))) return showing(wholeOf(given, rows, { color, size, form: 'strip' }, space), size)
    const bars = { ...asBars(given, color, size, color), isRanked: false }, { layers, across } = rolesOf(bars.view.layers, data)
    return alongTwo(bars, rows, layers, across, space)
  }
  if (!data.fields[at]) { const by = splitOf(given, asked[0], frame.places); return by < 0 ? figureOf(given, frame, space) : madeOf(by, rows) }
  const filled = frame.places.filter(({ rows }) => rows.length), series = frame.cuts.reduce((sum, { series }) => sum + series.length, 0)
  if (filled.length === 1) {
    // Only one of them: a number, or what it is made of.
    if (series === 1 && !view.lines.length) return figureOf(given, { ...frame, places: filled, own: null, cuts: frame.cuts.map(cut => ({ ...cut, amounts: cut.amounts.map(places => [places[frame.places.indexOf(filled[0])]]), ends: null })) }, space)
    if (frame.cuts.length === 1 && series > 1 && frame.cuts[0].stack !== 'side' && color >= 0 && !view.lines.length && !frame.left.length) return madeOf(color, filled[0].rows)
    form = settled(given, asked.map(role => (isCourse(role.mark) ? { ...role, mark: 'bar' } : role)), rows, true, space)
  }
  return (form.right ? rowsOf : columnsOf)(given, form.frame, space)
}
