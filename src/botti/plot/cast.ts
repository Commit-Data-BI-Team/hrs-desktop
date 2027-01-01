import type { Table } from '../../ai/contract'
import { shiftDay } from '../../capForecast'
import { weekday } from '../../commitments'
import { after, everyPlace } from './axis'
import { among } from './plot'
import type { Cell, Data, Dimension, Field, Layer, Mark, Tint, View } from '../page'
import { amountFrom, amountOf, byOrder, dateOf, isAmount, isTime, loose, namesOf, UNKNOWN, valueText } from '../values'

// Who plays which part in a chart: what the rows are put together by, what is measured, whose colour is whose, and what becomes "Other".
// Nothing here knows a place on the screen.

export type Chart = Extract<View, { as: 'chart' }>
/** Everything that a chart is made of. adds: for each field, whether its values can be added up. */
export type Given = { view: Chart; table: Table; data: Data; tint: Tint; today: string; adds: boolean[]; /** For each field, whether it says something of a row that is not the same for all of them. */ tells: boolean[]; /** For each field the one that says whose a value is, where one name stands for two things. */ owners: number[]; /** A value is one of the names that matter. */ isNear: (at: number, cell: Cell) => boolean; /** Its times are names, in the order of their amounts: the five longest days. */ isRanked?: boolean }
/** The rows that share a value. more: whose it is, when two things have the same name. rest: so many values are in it, when it is the rest of them. */
export type Group = { key: string; cell: Cell; text: string; more: string; near: boolean; rest: number; rows: number[] }

export const REST = 'var(--bo-rest)', FAINT = 'color-mix(in srgb, var(--bo-rest) 60%, transparent)', ACCENT = 'var(--tu-accent)', INK = 'var(--ink)'
/** More colours than these cannot be told apart. */
export const COLOURS = 5
export const OTHERS = '\u0000other'
/** The key of those whose name nobody knows. An empty one would mean all of them. */
const NOBODY = '\u0000nobody'

const keyOf = (cell: Cell | undefined) => (cell === null || cell === undefined ? '' : String(cell))
export const sumOf = (values: number[]) => values.reduce((sum, value) => sum + value, 0)
/** null: nothing of it is known. */
const sumKnown = (values: number[]) => (values.length ? sumOf(values) : null)
export function together<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) { const own = groups.get(key(item)); if (own) own.push(item); else groups.set(key(item), [item]) }
  return groups
}

// ---------- the table ----------

/** A table that came without its data, as far as its text says it: 62:30 are hours, 48% a percent, 12 a number. */
export function dataOf({ data, head, rows }: Table): Data {
  if (data) return data
  const fields = head.map((name, at): Field => {
    const texts = rows.map(row => row[at] ?? '').filter(text => text && text !== UNKNOWN), all = (form: RegExp) => texts.length > 0 && texts.every(text => form.test(text))
    return { name, kind: all(/^[+−-]?\d+:\d\d$/) ? 'hours' : all(/^[<+−-]?[\d.,]+%$/) ? 'percent' : all(/^[+−-]?[\d.,]+$/) ? 'number' : 'name' }
  })
  return { fields, rows: rows.map(row => fields.map((field, at) => (isAmount(field) ? amountFrom(field, (row[at] ?? '').replace('<', '')) : row[at] || null))) }
}
/** The place of a field in its table, -1 when there is none with this name. */
export function fieldAt({ fields }: Data, name: string) {
  const exact = fields.findIndex(field => field.name === name)
  return exact >= 0 || !loose(name) ? exact : fields.findIndex(field => loose(field.name) === loose(name))
}
/**
 * An average cannot be added up, nor can the days of customers who share a day: then the total of the table is smaller than the sum. A table
 * that has its totals as values says of each field by itself when it does not add up.
 */
function addsUp({ head, total }: Table, { rows, total: totals }: Data & { total?: Cell[] }, field: Field & { adds?: false }, at: number) {
  if (!isAmount(field) || field.adds === false || (!totals && /\b(?:per|average|mean|median|usual)\b/i.test(field.name))) return false
  if (totals) return true
  const values = rows.map(row => amountOf(row[at]) ?? 0), sum = sumOf(values), slack = 1 + values.length / 2
  if (field.kind === 'percent') return values.every(value => value >= 0) && Math.abs(sum - 100) < slack
  const told = amountFrom(field, total[head.indexOf(field.name)] ?? '')
  return told === null || told >= sum - slack
}
/** near: as the names stand in the text of the table. One that fits nothing is left alone. */
export function givenOf(view: Chart, table: Table, tint: Tint, today: string): Given {
  const data = dataOf(table), wanted = new Set(view.near.map(loose).filter(Boolean)), read = table.rows.length === data.rows.length
  const written = new Map<string, string>()
  if (wanted.size && read) data.fields.forEach(({ name }, at) => { const column = table.head.indexOf(name); if (column >= 0) data.rows.forEach((row, i) => written.set(`${at} ${keyOf(row[at])}`, loose(table.rows[i][column] ?? ''))) })
  return {
    view, table, data, tint, today, adds: data.fields.map((field, at) => addsUp(table, data, field, at)), tells: data.fields.map((_, at) => data.rows.length < 2 || data.rows.some(row => keyOf(row[at]) !== keyOf(data.rows[0][at]))), owners: data.fields.map((_, at) => ownerAt(data, at)),
    isNear: (at, cell) => wanted.size > 0 && at >= 0 && cell !== null && (wanted.has(written.get(`${at} ${keyOf(cell)}`) ?? '') || namesOf(data.fields[at], cell, today).some(name => wanted.has(name)))
  }
}

export type Amount = { value: number | null; rows: number[]; /** Different values that cannot be added up: this one is only the furthest from nothing. */ isLimit?: boolean }
/** What these rows have together. Of values that cannot be added up the largest one counts, and `amountText` says so. at: -1 counts the rows. */
export function amountIn({ data, adds }: Given, rows: number[], at: number): Amount {
  if (at < 0) return { value: rows.length, rows }
  const values = rows.flatMap(row => amountOf(data.rows[row][at]) ?? [])
  if (!values.length || adds[at]) return { value: sumKnown(values), rows }
  return { value: values.reduce((most, value) => (Math.abs(value) > Math.abs(most) ? value : most)), rows, isLimit: values.some(value => value !== values[0]) }
}
/** Days of two months that cannot be added up are no 9 days, but up to 9. */
export const amountText = (field: Field, { value, isLimit }: Amount, today: string, isSigned = false) => `${isLimit ? ((value ?? 0) < 0 ? 'down to ' : 'up to ') : ''}${valueText(field, value, today, isSigned)}`

// ---------- groups ----------

/** What belongs into what. Two tasks with one name in two projects are two tasks. */
const WITHIN: (Dimension | undefined)[] = ['work', 'thread', 'task', 'project', 'customer']
function ownerAt({ fields, rows }: Data, at: number) {
  const level = isTime(fields[at]) ? -1 : WITHIN.indexOf(fields[at]?.of)
  return level < 0 ? -1 : fields.findIndex(({ of }, owner) => WITHIN.indexOf(of) > level && new Set(rows.map(row => `${row[at]}\u0001${row[owner]}`)).size > new Set(rows.map(row => row[at])).size)
}
/** These rows by one of their fields, in the order in which its values appear. weekly: days as the weeks that they are in. */
export function groupsOf({ data, today, isNear, owners }: Given, rows: number[], at: number, weekly = false): Group[] {
  const field: Field = weekly ? { ...data.fields[at], kind: 'week' } : data.fields[at], owner = owners[at] ?? -1
  const cellOf = (row: number) => { const cell = data.rows[row][at] ?? null, date = weekly ? dateOf(cell) : ''; return date ? shiftDay(date, -weekday(date)) : cell }
  const groups = [...together(rows, row => `${keyOf(cellOf(row))}${owner < 0 ? '' : `\u0001${keyOf(data.rows[row][owner])}`}`)].map(([key, own]): Group => {
    const cell = cellOf(own[0])
    return { key: key || NOBODY, cell, text: valueText(field, cell, today), more: owner < 0 ? '' : valueText(data.fields[owner], data.rows[own[0]][owner], today), near: own.some(row => isNear(at, data.rows[row][at] ?? null)), rest: 0, rows: own }
  })
  if (owner < 0) return groups
  const names = together(groups, ({ text }) => text)
  return groups.map(group => (names.get(group.text)!.length > 1 ? group : { ...group, more: '' }))
}
/** A time goes on from its first to its last value, also where none of the rows is. */
export function goingOn({ today, isNear }: Given, groups: Group[], at: number, field: Field): Group[] {
  const byCell = new Map(groups.map(group => [keyOf(group.cell), group]))
  return everyPlace(field, groups.map(({ cell }) => cell)).map(cell => byCell.get(keyOf(cell)) ?? { key: keyOf(cell), cell, text: valueText(field, cell, today), more: '', near: isNear(at, cell), rest: 0, rows: [] })
}
/**
 * Only the first ones, and all others as one. One more row says more than an "Other" that holds a single one. isGrey: who has no colour of
 * its own. Two of them beside each other could not be told apart, so the second one is one of the others.
 */
export function joined(groups: Group[], most: number, isGrey: (group: Group) => boolean = () => false): Group[] {
  const kept = new Set<Group>(), greys = groups.filter(isGrey)
  for (const group of [...groups.filter(({ near }) => near), ...groups.filter(({ near }) => !near)]) if (kept.size < Math.max(1, most) && (group.near || !greys.includes(group) || greys.every(one => !kept.has(one)))) kept.add(group)
  const rest = groups.filter(group => !kept.has(group))
  if (rest.length < 2) return groups
  return [...groups.filter(group => kept.has(group)), { key: OTHERS, cell: null, text: `Other (${rest.length})`, more: '', near: false, rest: rest.length, rows: rest.flatMap(({ rows }) => rows) }]
}
export const bySize = (given: Given, at: number) => {
  const sizes = new Map<Group, number>(), size = (group: Group) => { const known = sizes.get(group) ?? Math.abs(amountIn(given, group.rows, at).value ?? 0); sizes.set(group, known); return known }
  return (a: Group, b: Group) => size(b) - size(a)
}
function sorted(given: Given, groups: Group[], at: number) {
  const { view: { sort } } = given, valueOf = (group: Group, none: number) => amountIn(given, group.rows, at).value ?? none
  if (sort === 'name') return [...groups].sort((a, b) => a.text.localeCompare(b.text, undefined, { numeric: true }))
  if (sort === 'most') return [...groups].sort((a, b) => valueOf(b, -Infinity) - valueOf(a, -Infinity))
  return sort === 'least' ? [...groups].sort((a, b) => valueOf(a, Infinity) - valueOf(b, Infinity)) : groups
}

// ---------- colours ----------

/** An amount in steps, or times as colours: the accent, weaker and stronger. */
export const strength = (percent: number) => (percent >= 100 ? ACCENT : `color-mix(in srgb, ${ACCENT} ${Math.round(percent)}%, var(--tu-card))`)
/** Who shares the grey. What matters never does. */
export const greyOf = ({ data, tint }: Given, at: number) => ({ cell, near }: Group) => !near && (cell === null || tint(data.fields[at], String(cell)) === REST)
/** One of the five colours, at least as light as they are in most themes. In Black & White two of them are as dark as what steps back. */
export const lit = (color: string) => color.replace(/^var\(--bo-(\d)\)$/, 'var(--bc-$1, var(--bo-$1))')
/**
 * A colour for each group, in this order: its own, or the next of the five that nobody has. The later a time, the stronger it is. What matters
 * has the first of those that are free, and is not grey. alone: no colour has to say whose it is, because the name stands beside it.
 */
export function coloursOf({ data, tint }: Given, at: number, groups: Group[], alone = false): string[] {
  const field = data.fields[at]
  if (isTime(field)) return groups.map(({ cell }, i) => tint(field, String(cell)) ?? strength(groups.length < 2 ? 100 : 36 + (64 * i) / (groups.length - 1)))
  const colours = groups.map(({ cell, rest }) => (rest || cell === null ? REST : tint(field, String(cell)) || '')), free = Array.from({ length: COLOURS }, (_, i) => `var(--bo-${i + 1})`).filter(color => !colours.includes(color)), near = [...groups.keys()].filter(i => groups[i].near)
  for (const i of near) if (!colours[i] || colours[i] === REST) colours[i] = (colours[i] && !colours.includes(ACCENT) ? ACCENT : free.shift()) ?? REST
  if (near.length === 1) colours[near[0]] = lit(colours[near[0]])
  let greys = 0
  return colours.map(color => color || (free.shift() ?? REST)).map(color => (color === REST && greys++ && !alone ? FAINT : color))
}
export type Kind = Group & { color: string }
/** Who has a colour: every value of a time in its order, of names the five that come first and all others as one. among: the rows of all small charts, which share a time. */
export function kindsOf(given: Given, rows: number[], at: number, first: (a: Group, b: Group) => number, among = rows): Kind[] {
  if (at < 0) return []
  const field = given.data.fields[at], mine = new Set(rows), kinds = isTime(field) ? groupsOf(given, among, at).sort((a, b) => byOrder(field, a.cell, b.cell)) : joined(groupsOf(given, rows, at).sort(first), COLOURS, greyOf(given, at)), colours = coloursOf(given, at, kinds)
  return kinds.map((kind, i) => ({ ...kind, rows: kind.rows.filter(row => mine.has(row)), color: colours[i] }))
}

// ---------- charts with two axes ----------

export type Roles = { mark: Mark; base: number; value: number; to: number; color: number; label: number; stack: Layer['stack'] }
export type Series = Group & { color: string; /** The field that is measured. */ at: number; field: Field; /** The field that divides its layer, and whose part of it this is. */ by: number; who: string; /** All of a layer, and not one of its colours. */ whole?: boolean; /** One of many that share a grey, because they cannot be added up. */ other?: boolean; /** One of a time: the later, the stronger. */ isTime?: boolean }
/** The marks of one kind: for each series and each place what it is. ends: where bars that float end, out of the field `to`. */
export type Cut = { mark: Mark; stack: 'stack' | 'share' | 'side'; series: Series[]; amounts: Amount[][]; ends: (number | null)[] | null; to: number; label: number }
export type Frame = {
  at: number
  base: Field | null
  places: Group[]
  /** Each place has a colour of its own. */
  own: string[] | null
  cuts: Cut[]
  /** Those that are left out, because they cannot be added up as one, or because nobody asked for them. */
  left: Group[]
  /** Its times are a list, such as the five longest days, and no axis on which time goes on. */
  isListed: boolean
  /** Its days are put together as weeks. */
  weekly: boolean
  /** One of its places matters, or one of those of the small charts beside it. */
  isNear: boolean
  /** Small charts have the same places, each at the same height. Otherwise each has its own: the tasks of a customer are not those of another one. */
  isCommon: boolean
}
const COUNT: Field = { name: 'Rows', kind: 'count' }
export const fieldOf = ({ fields }: Data, at: number) => fields[at] ?? COUNT
const sameScale = (a: Field, b: Field) => a.kind === b.kind && (a.unit ?? '') === (b.unit ?? '')

/** across: the amounts go to the right. A time of the day is measured like an amount when nothing else can be: when does a day begin? */
export function rolesOf(layers: Layer[], data: Data): { across: boolean; layers: Roles[] } {
  const { fields } = data, all = layers.map(layer => ({ ...layer, x: fieldAt(data, layer.x), y: fieldAt(data, layer.y), to: fieldAt(data, layer.x2), color: fieldAt(data, layer.color), size: fieldAt(data, layer.size), label: fieldAt(data, layer.label) }))
  let across = false, first: Roles | null = null
  const roles = all.flatMap(({ mark, x, y, to, color, size, label, stack }): Roles[] => {
    const loosely = x >= 0 && y >= 0 && !isAmount(fields[x]) && !isAmount(fields[y]), measured = (at: number) => isAmount(fields[at]) || (loosely && fields[at]?.kind === 'time'), up = measured(y), right = measured(x) && !up
    if (!first) across = right
    const value = up ? y : right ? x : [size, color, first ? -1 : fields.findIndex(isAmount)].find(at => isAmount(fields[at])) ?? -1, named = up ? x : right ? y : x >= 0 ? x : y
    const base = named < 0 && first ? first.base : named, ordered = isTime(fields[base]) || isAmount(fields[base])
    // A line leads from one time to the next. From one name to the next it would mean nothing, and no line has only one point.
    const single = color >= 0 && color !== base && data.rows.length > 1 && new Set(data.rows.map(row => keyOf(row[color]))).size === data.rows.length
    const role = { mark: ((mark === 'line' || mark === 'area') && ordered && !single) || mark === 'dot' || mark === 'tick' ? mark : 'bar' as const, value, to, label, stack, base, color: isAmount(fields[color]) ? -1 : color }
    // One chart has one axis and one scale. What does not fit them belongs into another view.
    if (first && (role.base !== first.base || !sameScale(fieldOf(data, value), fieldOf(data, first.value)))) return []
    first ??= role
    return [role]
  })
  return { across, layers: roles }
}

/** Names or days on both sides: what happened when, or who did how much on which day of the week. A time of the day is measured, not named. */
export const isMoments = (mark?: string, x?: Field, y?: Field) => (mark === 'dot' || mark === 'tick') && x !== y && [x, y].every(field => !!field && !isAmount(field) && field.kind !== 'time')

type Framing = { roles: Roles[]; rows: number[]; /** The frame of the whole chart, for a part of it: it has the same colours and places. */ whole?: Frame; weekly?: boolean; listed?: boolean; /** Small charts that each have longest days of their own share the names of all days. */ isForAll?: boolean }
export function frameOf(given: Given, { roles, rows, whole, weekly = !!whole?.weekly, listed = !!whole?.isListed, isForAll = false }: Framing): Frame {
  const { view, data, adds } = given, [first] = roles, { base: at } = first, kept = data.fields[at], base: Field | null = kept ? (weekly ? { ...kept, kind: 'week' } : kept) : null
  const ordered = !!base && (isTime(base) || isAmount(base)), isRanked = !!base && isTime(base) && !!given.isRanked, isListed = isRanked || listed, sums = roles.every(({ value }) => value < 0 || adds[value]), onlyLines = roles.every(({ mark }) => mark === 'line' || mark === 'area')

  // The places. A time goes on from its first to its last one, names stand as they are sorted, and the many small ones become one.
  let places: Group[], left: Group[] = []
  if (!base) places = [{ key: '', cell: null, text: '', more: '', near: false, rest: 0, rows }]
  else {
    const groups = groupsOf(given, rows, at, weekly)
    if (whole?.isCommon) {
      const rest = new Set(groups.map(({ key }) => key)), byKey = new Map(groups.map(group => [group.key, group]))
      whole.places.forEach(({ key }) => rest.delete(key))
      places = whole.places.map(place => ({ ...place, rows: place.rest ? groups.filter(({ key }) => rest.has(key)).flatMap(({ rows }) => rows) : byKey.get(place.key)?.rows ?? [] }))
      left = places.some(({ rest }) => rest) || ordered ? [] : groups.filter(({ key }) => rest.has(key))
    } else if (isTime(base) && !isListed) {
      const off = [5, 6].filter(day => !groups.some(({ cell }) => weekday(dateOf(cell)) === day))
      places = goingOn(given, groups, at, base)
      // A line goes on from Thursday to Sunday when nobody works in between.
      if (onlyLines && base.kind === 'day' && places.length > 7) places = places.filter(({ cell }) => !off.includes(weekday(dateOf(cell))))
    } else {
      const known = ordered ? groups.filter(({ cell }) => cell !== null).sort((a, b) => byOrder(base, a.cell, b.cell)) : groups, all = ordered && !isRanked ? known : sorted(given, known, first.value)
      places = view.top > 0 && (!ordered || isRanked) ? (sums && !isRanked && view.sort !== 'least' ? joined(all, view.top) : all.filter(({ near }, i) => i < view.top || near)) : all
      left = places.some(({ rest }) => rest) ? [] : all.filter(place => !places.includes(place))
    }
  }
  // A name among the colours of the longest days is about these days and no others, because nothing says that there are more.
  const seen = isRanked && !isForAll ? places.flatMap(({ rows }) => rows) : rows
  const placeOf = new Map(places.flatMap(({ rows }, i) => rows.map(row => [row, i] as const)))
  const own = base && first.color === at ? (() => {
    const known = new Map(whole?.own && whole.places.map(({ key }, i) => [key, whole.own![i]])), inOrder = [...places].sort(ordered ? (a, b) => byOrder(base, a.cell, b.cell) : bySize(given, first.value)), colours = coloursOf(given, at, inOrder, true)
    return places.map(place => known.get(place.key) ?? colours[inOrder.indexOf(place)])
  })() : null

  const marks = [...new Set(roles.map(({ mark }) => mark))]
  const cuts = marks.map((asked, m): Cut => {
    const mine = roles.filter(role => role.mark === asked), mark = whole?.cuts[m]?.mark ?? asked, series: Series[] = []
    // A small chart is divided as all of them are, whatever would tell its own rows apart.
    if (whole) {
      const known = whole.cuts[m].series, keysBy = new Map([...new Set(known.map(({ by }) => by))].map(by => [by, by < 0 ? new Map<string, number[]>() : new Map(groupsOf(given, seen, by).map(({ key, rows }) => [key, rows]))]))
      series.push(...known.map(one => {
        const groups = [...keysBy.get(one.by)!], isOwn = (key: string) => known.some(other => other.by === one.by && other.at === one.at && other.who === key)
        return { ...one, rows: one.whole ? seen : one.rest ? groups.flatMap(([key, rows]) => (isOwn(key) ? [] : rows)) : groups.find(([key]) => one.who === key)?.[1] ?? [] }
      }))
    } else mine.forEach((role, i) => {
      const { value } = role, field = fieldOf(data, value), color = splitOf(given, role, places)
      if (color < 0) {
        // The first one matters. What it is compared with is pale, a line on columns is as light as the text.
        const colour = mark === 'tick' ? INK : m ? (i ? REST : `color-mix(in srgb, ${INK} 82%, transparent)`) : i === 1 && mine.length === 2 ? REST : i ? `var(--bo-${Math.min(i + 1, COLOURS)})` : ACCENT
        return void series.push({ key: `${m}.${i}`, cell: null, text: field.name, more: '', near: false, rest: 0, rows: seen, color: colour, at: value, field, by: -1, who: '', whole: true })
      }
      const groups = groupsOf(given, seen, color)
      const time = isTime(data.fields[color]), all = groups.sort(time ? (a, b) => byOrder(data.fields[color], a.cell, b.cell) : bySize(given, value))
      const some = time ? all : joined(all, ordered && !isRanked && view.top > 0 ? Math.min(view.top, COLOURS) : COLOURS, greyOf(given, color)), rest = some.find(({ rest }) => rest)
      // The others can only be one where they can be added up. If not they are all there, without a colour of their own.
      const others = rest && !adds[value] && value >= 0 ? all.filter(one => !some.includes(one)) : [], inOrder = others.length ? [...some.filter(one => one !== rest), ...others] : some
      // What matters stands at the zero line, where one place can be compared with the next. The order of a time stays.
      const shown = time ? inOrder : [...inOrder.filter(({ near }) => near), ...inOrder.filter(({ near }) => !near)], colours = coloursOf(given, color, shown)
      shown.forEach((group, n) => {
        // A customer who has columns and a line is there twice, and lights up with both of them.
        const other = others.includes(group), key = other ? among(OTHERS, group.key) : group.key
        series.push({ ...group, key: m || i ? among(key, `${m}.${i}`) : key, who: group.key, color: colours[n], at: value, field, by: color, other, isTime: time })
      })
    })
    // Two dots at one line are compared, also when one of them is nothing. Of many only those are there that the table has.
    const [{ to, stack: wanted, label }] = mine, isMany = (mark === 'dot' || mark === 'tick') && series.filter(({ whole }) => !whole).length > 2
    const amounts = series.map(({ rows, at: value }): Amount[] => {
      const byPlace = together(rows, row => String(placeOf.get(row) ?? ''))
      return places.map((place, p) => {
        const own = byPlace.get(String(p))
        if (own) return amountIn(given, own, value)
        // Who is not in the table for a week had nothing in it. A line stops where nobody is in it, because then nothing may be known, and a small chart has no line of somebody who is in another one.
        return { value: adds[value] && !isMany && (mark === 'bar' || (rows.length > 0 && (place.rows.length || whole?.places[p]?.rows.length))) ? 0 : null, rows: [] }
      })
    })
    // What does not add up stands beside each other, and so do two layers, which are not the parts of one. Who is alone at its place is all of it, so its share would say nothing.
    const isSum = mine.length < 2 && series.every(({ at }) => at < 0 || adds[at]), isAlone = places.every((_, p) => amounts.filter(own => own[p].value).length < 2)
    // What went down has no share in what went up.
    const isBelow = () => series.some(({ at, rows }) => rows.some(row => (amountOf(data.rows[row][at] ?? null) ?? 0) < 0))
    const stack = whole?.cuts[m]?.stack ?? (!isSum ? 'side' : wanted === 'share' && (isAlone || isBelow()) ? 'stack' : wanted || 'stack')
    return {
      // Of areas in front of each other nobody sees the third one.
      mark: mark === 'area' && stack === 'side' && series.length > 2 ? 'line' : mark, series, label, to, stack, amounts,
      ends: to < 0 ? null : places.map(({ rows }) => amountOf(rows.map(row => data.rows[row][to]).find(cell => cell !== null)))
    }
  })
  return { at, base, places, own, cuts, left, weekly, isListed, isNear: !!whole?.isNear || places.some(({ near }) => near), isCommon: true }
}
/** The field that divides the marks of a layer: its colour, or whatever tells rows at one place apart when their values cannot be added up. */
export function splitOf({ data, adds, view }: Given, { base, value, color }: Roles, places: Group[]) {
  if (color >= 0) return color === base ? -1 : color
  if (value < 0 || adds[value] || !places.some(({ rows }) => new Set(rows.map(row => data.rows[row][value])).size > 1)) return -1
  return data.fields.findIndex((field, at) => at !== base && at !== fieldAt(data, view.facet) && !isAmount(field) && places.every(({ rows }) => new Set(rows.map(row => keyOf(data.rows[row][at]))).size === rows.length))
}

/** Something else is near: a place, or a series. When both are, only what is both of it is strong. */
export function backOf({ isNear: place, cuts }: Frame) {
  const series = cuts.some(({ series }) => series.some(({ near }) => near))
  return (one: Group | null, other: Series | null) => (place && !!one && !one.near) || (series && !!other && !other.near && !other.whole)
}
/** A day says by itself in which week and in which month it is, and which day of the week. */
function isSaid({ kind }: Field, cell: Cell, days: string[]) {
  const date = kind === 'week' || kind === 'month' ? dateOf(cell) : ''
  return days.some(day => (date ? date <= day && day < after(date, kind) : kind === 'weekday' && cell !== null && Number(cell) === weekday(day)))
}
/** What else the table knows about these rows: of one what is said nowhere yet, of several what can be added up. */
export function detailsOf({ data, adds, tells, today }: Given, rows: number[], shown: number[], most = 4): [name: string, value: string][] {
  const days = rows.length === 1 ? data.fields.flatMap(({ kind }, at) => (kind === 'day' ? dateOf(data.rows[rows[0]][at] ?? null) || [] : [])) : []
  return data.fields.flatMap((field, at): [string, string][] => {
    if (shown.includes(at) || !rows.length || (rows.length > 1 ? !adds[at] : !tells[at] || isSaid(field, data.rows[rows[0]][at] ?? null, days))) return []
    const cell = rows.length > 1 ? sumKnown(rows.flatMap(row => amountOf(data.rows[row][at]) ?? [])) : data.rows[rows[0]][at]
    return cell === null || cell === '' || cell === undefined ? [] : [[field.name, valueText(field, cell, today)]]
  }).slice(0, most)
}
