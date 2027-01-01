import { roomIn } from '../letters'
import type { Tint } from '../page'
import { byOrder, isAmount, isTime, valueText } from '../values'
import { ACCENT, amountIn, bySize, coloursOf, fieldAt, fieldOf, frameOf, groupsOf, INK, joined, lit, REST, rolesOf, sumOf, type Chart, type Frame, type Given, type Group } from './cast'
import { strengthsOf, turned } from './cells'
import { drawn, formOf, partsPlayed, scaleOver, settled, wholePlayed, type Shared } from './forms'
import { lowest, measured, nameOf, refsOf, type Space } from './measure'
import { partsOf } from './parts'
import { together, type Key, type Plot, type Shape, type Word } from './plot'

// A small chart for each value of a field, two in a row. All of them have the same colours and the same scale, so that they can be compared.

/** Above HIGHEST there are fewer of them, but four to compare, and above FAR_TOO_HIGH two are enough. */
const HEAD = 22, BETWEEN = 20, BELOW = 18, HIGHEST = 430, FAR_TOO_HIGH = 470

/**
 * Small charts with one mark each say less than one chart that has all of these marks: a pie with one part is a part of all of them, one number
 * for each customer is a chart by customer, and where each has one row its colour says whose it is. null: they are worth it.
 */
export function asOne(given: Given, rows: number[], groups: Group[]): Chart | null {
  const { view, data } = given, form = formOf(given), one = { ...view, facet: '' }, at = (name: string) => fieldAt(data, name)
  if (form === 'whole' || form === 'tiles') return groups.every(({ rows }) => groupsOf(given, rows, wholePlayed(given).name).length < 2) ? one : null
  if (form === 'along' && view.layers.length) {
    const { layers: [{ base }], across } = rolesOf(view.layers, data)
    if (base < 0 || groupsOf(given, rows, base).length < 2) return { ...one, layers: view.layers.map(layer => (across ? { ...layer, y: view.facet } : { ...layer, x: view.facet })) }
  }
  if (groups.some(({ rows }) => rows.length > 1)) return null
  return form === 'cells' || form === 'flow' ? one : { ...one, layers: view.layers.map(layer => (at(layer.color) >= 0 && !isAmount(data.fields[at(layer.color)]) ? layer : { ...layer, color: view.facet })) }
}
/** Whether they have the same places, because most of them have most of these. Of many names each has only its own, and of the longest days as well. */
function isShared({ base, places, isListed }: Frame, groups: Group[], isRanked = false) {
  if (isRanked) return false
  if (!base || (isTime(base) && !isListed) || isAmount(base)) return true
  const whose = new Map(groups.flatMap(({ rows }, i) => rows.map(row => [row, i] as const))), held = sumOf(places.map(({ rows }) => new Set(rows.flatMap(row => whose.get(row) ?? [])).size))
  // Of two charts half of the lines would be empty where no name is in both of them.
  return held > places.length * 1.3 && (places.length <= 8 || held >= (places.length * groups.length) / 2)
}

/** A name has the same colour in every one of them, as if all of their rows were one chart, and a time is as strong. */
function tintOf(given: Given, rows: number[]): Tint {
  const { data, tint } = given, known = new Map<number, Map<string, string>>()
  return (field, name) => {
    const at = data.fields.indexOf(field)
    if (at < 0 || isAmount(field)) return tint(field, name)
    if (!known.has(at)) {
      const all = groupsOf(given, rows, at).sort(isTime(field) ? (a, b) => byOrder(field, a.cell, b.cell) : bySize(given, data.fields.findIndex(isAmount))), colours = coloursOf(given, at, all, true)
      known.set(at, new Map(all.map(({ cell }, i) => [String(cell), colours[i]])))
    }
    return known.get(at)!.get(name) ?? tint(field, name)
  }
}

/** The words that both of them begin with. */
const sameWords = (a: string, b: string) => { const words = b.split(' '), at = a.split(' ').findIndex((word, i) => word !== words[i]); return at < 0 ? a : words.slice(0, at).join(' ') || a }
/** Whatever has a colour in one of them is named once, in this order. So is a line across them; what it is worth in each of them is left out of its name. */
function namesOfAll(plots: Plot[], order: string[]): Key[] {
  const names = new Map<string, Key>(), isAcross = ({ look }: Key) => Number(look === 'dash' || look === 'dots')
  for (const key of plots.flatMap(({ keys }) => keys)) {
    const known = names.get(key.key)
    names.set(key.key, { ...key, text: known ? sameWords(known.text, key.text) : key.text, rows: [...known?.rows ?? [], ...key.rows], back: known?.back || key.back })
  }
  // What none of them shows has no name here.
  return [...names.values()].filter(({ of, rows }) => !of || rows.length > 0).sort((a, b) => isAcross(a) - isAcross(b) || order.indexOf(a.key) - order.indexOf(b.key))
}

/** x, y: where it begins. back: another one matters. colour: what it is painted with instead of the accent. */
type Place = { i: number; column: number; row: number; x: number; y: number; name: string; back: boolean; colour: string | null }
/** A chart at its place among the others, with its head above it. */
function moved(plot: Plot, head: Word[], { i, column, row, x: dx, y, name, back, colour }: Place): Plot {
  const dy = y + HEAD, shift = `translate(${dx} ${dy})`, of = (key: string) => `${i} ${key}`, own = (key?: string) => key && of(key), box = <T extends { x: number; y: number } | undefined>(one: T): T => one && { ...one, x: one.x + dx, y: one.y + dy }
  const dyed = (shape: Shape): Shape => (colour ? { ...shape, fill: shape.fill?.replace(ACCENT, colour), stroke: shape.stroke?.replace(ACCENT, colour) } : shape)
  return {
    ...plot,
    rules: plot.rules.map(rule => ({ ...rule, key: of(rule.key), shift })),
    sheets: plot.sheets.map(({ key, how, from: [fx, fy], shapes }) => ({ key: of(key), how, from: [fx + dx, fy + dy], shapes: shapes.map(shape => ({ ...dyed(shape), key: of(shape.key), at: own(shape.at), back: shape.back || back, shift })) })),
    words: [...plot.words.map(word => ({ ...word, y: word.y + HEAD })), ...head].map(word => ({ ...word, key: of(word.key), at: own(word.at), x: word.x + dx, y: word.y + y })),
    spots: plot.spots.map(spot => ({
      ...spot, key: of(spot.key), at: spot.at && of(spot.at), title: `${spot.title} · ${name}`, said: `${name}: ${spot.said}`, tip: { ...spot.tip, name: [spot.tip.name, name].filter(Boolean).join(' · ') },
      box: box(spot.box), hit: box(spot.hit), anchor: box(spot.anchor), far: spot.far && ((px, py) => spot.far!(px - dx, py - dy)), shift, over: spot.over?.map(shape => ({ ...dyed(shape), shift })),
      // The arrow keys leave one of them only at its edge.
      place: [spot.place[0] + column * 1000, spot.place[1] + row * 1000]
    }))
  }
}

/** fewer: so many rows of them, when all of them would be too high. */
export function panelsOf(asked: Given, rows: number[], facet: number, groups: Group[], space: Space, fewer = 0): Plot {
  const given = { ...asked, tint: tintOf(asked, rows) }, { view, data, adds, today } = given, { wide, look, all } = space, field = data.fields[facet], roomOf = (text: string) => roomIn(look)(text, look.small)
  const form = formOf(given), mark = view.layers[0]?.mark ?? 'bar', { x, y, to, color, size, label, isName, amount } = partsPlayed(given), value = amount(y, x, size, color, label), isParts = form === 'whole' || form === 'tiles', isAlong = form === 'along'
  if (isTime(field)) groups.sort((a, b) => byOrder(field, a.cell, b.cell))
  else if (view.sort || (value >= 0 && adds[value])) groups.sort(view.sort === 'name' ? (a, b) => a.text.localeCompare(b.text) : view.sort === 'least' ? (a, b) => -bySize(given, value)(a, b) : bySize(given, value))

  // ----- how many of them, and which ones
  const columns = wide < 260 || form === 'spans' || form === 'moments' || form === 'flow' || form === 'tiles' || (form === 'cells' && x >= 0 && !fitsHalf()) ? 1 : 2, own = columns === 1 ? wide : (wide - BETWEEN) / 2, small: Space = { ...space, wide: own, small: true }
  const lines = fewer || Math.min(columns === 1 ? 6 : 4, Math.ceil(groups.length / columns)), most = all ? groups.length : columns * lines
  // The others can be one chart where amounts are added up. Times and dots of many different ones would only be a heap, and of two charts the second one says more when it is somebody's.
  const isSum = !isTime(field) && form !== 'spans' && form !== 'moments' && form !== 'dots' && value >= 0 && adds[value], shown = groups.length <= most ? groups : isSum && most > 2 ? joined(groups, most - 1) : some()

  // ----- what they have in common
  // The name above a chart says already whose it is, so its colour needs no legend.
  const isOwn = !isParts && color === facet, inner: Given = { ...given, tells: given.tells.map((tells, at) => tells && at !== facet), view: { ...view, layers: isOwn ? view.layers.map(layer => (fieldAt(data, layer.color) === facet ? { ...layer, color: '' } : layer)) : view.layers } }, shared: Shared = {}
  if (form === 'whole') { const { name, value } = wholePlayed(inner); shared.known = partsOf(inner, rows, name, value) }
  if (isAlong) {
    const { layers, across } = rolesOf(inner.view.layers, data), { frame: whole, right } = settled(inner, layers, rows, across, small, true), frame = { ...whole, isCommon: isShared(whole, shown, inner.isRanked) }, frames = shown.map(({ rows }) => frameOf(inner, { roles: layers, rows, whole: frame }))
    // A line across them, or the mean of one of them, is inside of all of them.
    const { field, low, high, of } = measured(frames), held = frames.flatMap(frame => refsOf(inner, frame, field).flatMap(({ value }) => value ?? [])), solid = right || frame.cuts.some(({ mark }) => mark === 'bar' || mark === 'area')
    Object.assign(shared, { frame, right, scale: scaleOver(field, Math.min(solid ? low : lowest(of.flat()), ...held), Math.max(high, ...held), right, solid) })
  }
  // What a square, a date or the size of a dot means is the same in all of them, so they are laid out once more with what all of them know.
  const alone = shown.map(({ rows }) => drawn(inner, rows, small, shared)), reach = alone.find(({ reach }) => reach)?.reach?.map((_, i) => alone.flatMap(plot => plot.reach?.[i] ?? []))
  const plots = reach ? shown.map(({ rows }) => drawn(inner, rows, { ...small, reach, among: shown.flatMap(({ rows }) => rows) }, shared)) : alone

  // ----- where they stand
  const tops: number[] = []
  let high = -BELOW
  for (let i = 0; i < plots.length; i += columns) { tops.push(high + BELOW); high += BELOW + HEAD + Math.max(...plots.slice(i, i + columns).map(({ high, empty }) => (empty ? 24 : high))) }
  // Fewer of them where each is a high one, but never so few that there is nothing to compare.
  if (!all && high > HIGHEST && columns * (lines - 1) >= (high > FAR_TOO_HIGH ? 2 : columns > 1 ? 4 : isSum ? 3 : 2)) return panelsOf(asked, rows, facet, groups, space, lines - 1)
  // What matters can be inside of only one of them. Along an axis and in squares all of them know that already.
  const hasNear = (own: number[]) => own.some(row => [x, y, to, color, label].some(at => isName(at) && given.isNear(at, data.rows[row][at] ?? null))), isInside = !isAlong && form !== 'cells' && hasNear(rows)
  const isNear = groups.some(({ near }) => near), merged = together(plots.map((plot, i) => {
    const group = shown[i], name = nameOf(group), column = i % columns, row = Math.floor(i / columns), back = (isNear && !group.near) || (isInside && !hasNear(group.rows)), sum = value >= 0 && adds[value] && (mark !== 'dot' || form === 'moments') && mark !== 'ring' ? valueText(fieldOf(data, value), amountIn(given, group.rows, value).value, today) : ''
    const head: Word[] = [{ key: 'title', text: name, x: 0, y: 8, wide: own - (sum ? roomOf(sum) + 10 : 0), name: true, look: 'bold', color: back ? 'var(--tu-muted)' : INK }]
    if (sum) head.push({ key: 'sum', text: sum, x: own, y: 8, side: 'end', look: 'small' })
    if (plot.empty) head.push({ key: 'empty', text: plot.empty, x: 0, y: HEAD + 8, look: 'small' })
    return moved(plot, head, { i, column, row, x: column * (own + BETWEEN), y: tops[row], name, back, colour: isOwn ? paintedAs(group) : null })
  }))
  const strengths = reach && plots.some(({ sheets }) => sheets.some(({ key }) => key === 'cells')) ? strengthsOf(given, [color, size, label, x, y].find(at => isAmount(data.fields[at])) ?? data.fields.findIndex(isAmount), reach[0], space, high, 0) : null
  if (strengths) { merged.words.push(...strengths.words); merged.sheets.push({ key: 'strengths', how: 'fade', from: [0, 0], shapes: strengths.shapes }) }
  return { ...merged, high: strengths?.high ?? high, keys: namesOfAll(plots, shared.known?.map(({ key }) => key) ?? []), more: plots.some(({ more }) => more) ? true : groups.length > shown.length ? groups.length : undefined }

  /** Whether a grid has room in half a card: a time needs only a few of its words, names need all of them. */
  function fitsHalf() {
    const [across, down] = turned(data.fields, x, y), half = (wide - BETWEEN) / 2, longest = (at: number) => (at < 0 ? 0 : Math.max(0, ...groupsOf(given, rows, at).map(one => roomOf(nameOf(one))))), count = across < 0 ? 0 : groupsOf(given, rows, across).length
    return count > 0 && count <= 8 && (isTime(data.fields[across]) || longest(across) + 4 <= (half - Math.min(half * 0.45, longest(down)) - 12) / count)
  }
  /** The first of them, and of a time the last ones. What is near is among them. */
  function some() {
    const order = isTime(field) ? [...groups].reverse() : groups, kept = new Set([...order.filter(({ near }) => near), ...order.filter(({ near }) => !near)].slice(0, most))
    return groups.filter(group => kept.has(group))
  }
  /** What a customer is painted with everywhere else. The one that matters is not grey. */
  function paintedAs({ cell, near }: Group) {
    const own = cell !== null ? asked.tint(field, String(cell)) : shown.some(({ cell }) => cell !== null && asked.tint(field, String(cell))) ? REST : null
    return !near || !own ? own : own === REST ? null : lit(own)
  }
}
