import { roomIn } from '../letters'
import { scaleFor } from '../scale'
import { isTime, lineText, valueText } from '../values'
import { dayText, shortText, spread } from './axis'
import { amountIn, INK, type Frame, type Given, type Group } from './cast'
import { lineAround } from './clear'
import { at, crossed, HAIR, marksOf, ringOf, TRACK, type Axes } from './marks'
import { dashOf, isSigned, isStacked, keysOf, meant, measured, refKey, refsOf, sayingsOf, type Measured, type Space } from './measure'
import type { Key, Plot, Shape, Spot, Word } from './plot'
import { rounded } from './shapes'

// Amounts that go to the right: a line for each name, with its bar and its number.

/** No chart is higher than this before somebody asks for all of it. */
export const TALL = 320
/** One of several charts, which stand below each other where it is narrow. */
const SMALL = 270
const LINE = 16, GAP = 12, QUIET = 'var(--tu-muted)'

/** The same with only some of its places. */
function only(frame: Frame, shown: number[]): Frame {
  return { ...frame, places: shown.map(p => frame.places[p]), left: [...frame.left, ...frame.places.filter((_, p) => !shown.includes(p))], own: frame.own && shown.map(p => frame.own![p]), cuts: frame.cuts.map(cut => ({ ...cut, amounts: cut.amounts.map(amounts => shown.map(p => amounts[p])), ends: cut.ends && shown.map(p => cut.ends![p]) })) }
}

export function rowsOf(given: Given, whole: Frame, { wide, look, all, small, scale, reach }: Space, every: Measured = measured([whole])): Plot {
  const roomOf = roomIn(look), { field } = every, { base } = whole, size = small ? look.small : look.text, bars = whole.cuts.find(({ mark }) => mark === 'bar'), sides = bars && !isStacked(bars) ? bars.series.length : 1
  // The numbers of all of them, because it is not said yet which ones are shown. Several dots in one line have no number that is theirs, so there is a scale below them.
  const [first] = whole.cuts, numberSize = sides > 1 || small ? look.small : look.text, all0 = sayingsOf(given, whole, field), isMany = first.mark !== 'bar' && first.series.length > 1 && !first.series[0].whole && (small || whole.places.some((_, p) => first.amounts.filter(own => own[p].value !== null).length > 1)), ownOf = (p: number) => (first.series[0].whole ? first.amounts[0][p].value : first.amounts.map(own => own[p].value).find(value => value !== null) ?? null)
  const signed = isSigned(given, whole), written = whole.places.map((_, p) => isMany ? [''] : sides > 1 ? first.series.map((one, s) => valueText(one.field, first.amounts[s][p].value, given.today, signed)) : [all0[p].tip.value || valueText(first.series[0].field, ownOf(p), given.today, signed)]), ownRoom = Math.ceil(Math.max(0, ...written.flat().map(text => roomOf(text, numberSize))))
  // Bars that are compared begin at the same place and have the same room, so small charts share the widest name and the widest number of all of them.
  const [names = [], rooms0 = []] = reach ?? [], numberRoom = Math.max(ownRoom, ...rooms0)
  // Names stand beside their bars where there is room for both. A time has a short name as well: Thu, Nov, Sun 13. Among days of several months that would say too little.
  const full = ({ text }: Group) => text, brief = ({ text, cell }: Group) => (cell === null || !base ? text : base.kind === 'day' ? dayText(cell) : shortText(base, cell)), longestOf = (name: (place: Group) => string) => Math.ceil(Math.max(0, ...whole.places.map(place => roomOf(name(place), size) + (place.more ? roomOf(` · ${place.more}`, size) : 0))))
  const fits = (longest: number) => longest <= wide * (small || isTime(base ?? undefined) ? 0.42 : 0.36) && wide - longest - numberRoom > 60, nameOf = !fits(Math.max(longestOf(full), ...names)) && isTime(base ?? undefined) && !whole.isListed && fits(longestOf(brief)) && new Set(whole.places.map(brief)).size === whole.places.length ? brief : full
  const longest = Math.max(longestOf(nameOf), ...(nameOf === full ? names : [])), isBeside = fits(longest), named = longest > 0
  const pitch = look.small + 3, thick = small ? 8 : isBeside || !named ? 12 : 8, thin = 9, bundle = sides > 1 ? (sides - 1) * pitch + thin : thick
  // What crosses a bar is higher than the bar, and does not reach the words above it.
  const letters = look.text + 6, line = letters + (whole.cuts.some(({ mark }) => mark === 'tick') || given.view.lines.length ? 3 : 0)
  const high = isBeside || !named ? Math.max(small ? (look.touch ? 28 : 22) : look.touch ? 34 : 27, bundle + 14) : line + bundle + (look.touch ? 20 : 16)

  // What is near is there in any case, also when it is a small one.
  const room = Math.max(3, Math.floor((small ? SMALL : TALL) / high)), many = !all && whole.places.length > room + 1, near = whole.places.flatMap(({ near }, p) => (near && p >= room ? [p] : []))
  const shown = many ? [...whole.places.keys()].filter(p => p < room - near.length || near.includes(p)).slice(0, Math.max(room, near.length)) : [...whole.places.keys()]
  const frame = only(whole, shown), { places, cuts } = frame, { pieces } = measured([frame]), sayings = sayingsOf(given, frame, field), series = cuts.flatMap(({ series }, c) => series.map((one, s) => ({ one, c, s })))

  // ----- the numbers at the end of each line
  const extra = first.label >= 0 && !first.series.some(({ at }) => at === first.label) && first.label !== frame.at ? first.label : -1, share = first.stack === 'share' && first.series.length > 1
  const numbers = shown.map(p => written[p])
  const second = places.map(({ rows }) => { if (extra < 0 || !rows.length) return ''; const cell = rows.length === 1 ? given.data.rows[rows[0]][extra] : amountIn(given, rows, extra).value; return cell === null || (rows.length > 1 && !given.adds[extra]) ? '' : valueText(given.data.fields[extra], cell, given.today) })
  // What else is written at a bar goes when it would take the room of the bar.
  const wanted = Math.ceil(Math.max(0, ...second.map(text => roomOf(text, look.small)))), secondRoom = wide - (isBeside ? longest : 0) - numberRoom - wanted > 90 ? wanted : 0, end = secondRoom ? secondRoom + 10 : 0
  // Half of a dot is beyond its value.
  const round = whole.cuts.some(({ mark }) => mark === 'dot') ? 6 : 0, left = isBeside && named ? longest + GAP : round, right = isBeside || !named || sides > 1 ? numberRoom + end + 10 : round

  // ----- the bars
  const refs = refsOf(given, whole, field).filter(({ value }) => value !== null), held = refs.map(({ value }) => value!), limits = scale ?? { from: Math.min(every.low, ...held), to: Math.max(every.high, ...held), lines: [] }, { from, to, lines } = isMany ? scaleFor(field, limits.from, limits.to, small || wide < 240 ? 2 : 3) : limits, unit = (wide - left - right) / (to - from || 1), x = (value: number) => left + (value - from) * unit
  const said = refs.map(({ text, written }) => `${text} ${written}`.trim()), rooms = said.map(text => roomOf(text, look.small)), centres = refs.map(({ value }, i) => Math.min(wide - rooms[i] / 2, Math.max(rooms[i] / 2, x(value!))))
  // Two of them side by side could touch: then they are explained above the chart.
  const over = small || centres.some((one, i) => centres.some((other, j) => j > i && Math.abs(one - other) < (rooms[i] + rooms[j]) / 2 + 8)), head = refs.length && !over ? LINE + 4 : 0
  const top = (p: number) => head + p * high, middle = (p: number) => top(p) + (isBeside || !named ? high / 2 : (look.touch ? 6 : 4) + line + bundle / 2), axes: Axes = { across: true, zero: x(0), unit, middle }
  const { sheets, boxes } = marksOf(frame, pieces, axes, { thick, thin, step: pitch }, 0), tall = head + places.length * high

  const isAway = places.some(({ near }) => near), quiet = (place: Group) => (isAway && !place.near ? QUIET : undefined)
  const words: Word[] = places.flatMap((place, p): Word[] => {
    const textLine = isBeside || !named ? middle(p) : top(p) + (look.touch ? 6 : 4) + letters / 2 - 1, whose = { at: place.key }, unknown = sayings[p].nothing
    return [
      ...(named ? [{ key: `name ${place.key}`, text: nameOf(place), more: place.more || undefined, x: 0, y: textLine, wide: isBeside ? longest + 2 : wide - (sides > 1 ? (end && end + 8) : Math.ceil(roomOf(numbers[p][0], numberSize)) + end + 8), look: small ? 'small' as const : undefined, name: true, color: place.rest ? QUIET : quiet(place) ?? INK, ...whose }] : []),
      ...(isMany ? [] : numbers[p].map((text, s): Word => ({ key: `number ${place.key} ${s}`, text, x: wide - end, y: sides > 1 ? middle(p) + (s - (sides - 1) / 2) * pitch : textLine, side: 'end', look: numberSize === look.small ? 'small' : undefined, color: unknown || share ? QUIET : quiet(place) ?? INK, ...whose }))),
      ...(secondRoom && second[p] ? [{ key: `second ${place.key}`, text: second[p], x: wide, y: textLine, side: 'end' as const, look: 'small' as const, ...whose }] : [])
    ]
  })
  if (!over) refs.forEach(({ key, value }, i) => words.push({ key: `ref ${key}`, text: said[i], x: Math.min(wide - rooms[i] / 2, Math.max(rooms[i] / 2, x(value!))), y: LINE / 2, side: 'middle', look: 'small', color: INK }))
  // Where the names stand above their bars, a line across them would run through the words: each bar has a stroke of its own.
  const rules: Shape[] = from < 0 ? [{ key: 'zero', d: isBeside || !named ? `M${Math.round(x(0)) + 0.5} ${head}V${tall}` : places.map((_, p) => `M${Math.round(x(0)) + 0.5} ${Math.round(middle(p) - bundle / 2) - 2}v${bundle + 4}`).join(''), stroke: TRACK, wide: 1 }] : []
  const crossing = refs.map((ref): Shape => (isBeside || !named ? { key: `ref ${ref.key}`, d: `M${x(ref.value!)} ${head ? head - 3 : 0}V${tall}`, stroke: QUIET, wide: 1.5, dash: dashOf(ref), blunt: true }
    : { key: `ref ${ref.key}`, d: places.map((_, p) => `M${x(ref.value!)} ${middle(p) - bundle / 2 - 3}v${bundle + 6}`).join(''), stroke: INK, wide: 2, blunt: true }))
  if (isMany) {
    const most = Math.max(Math.abs(from), to), values = [...new Set([0, ...lines])].filter(value => value >= from && value <= to)
    rules.push(...values.map((value): Shape => ({ key: `scale ${value}`, d: lineAround(words, look, [Math.round(x(value)) + 0.5, head], [Math.round(x(value)) + 0.5, tall]), stroke: HAIR, wide: 1 })))
    const ticks = values.map(value => ({ at: value, text: lineText(field, value, most) })), ends = [ticks[0].at, ticks[ticks.length - 1].at]
    words.push(...spread([ticks, ticks.filter(({ at }) => !at || ends.includes(at)), ticks.filter(({ at }) => !at || at === ends[1]), ticks.filter(({ at }) => !at)], x, 0, wide, look).map((word): Word => ({ key: `scale ${word.at}`, text: word.text, x: word.x + word.wide / 2, y: tall + 5 + LINE / 2, side: 'middle', look: 'small' })))
  }

  const spots = places.flatMap((place, p): Spot[] => {
    const saying = sayings[p], row = { x: -8, y: top(p), wide: wide + 16, high }, own = series.flatMap(({ c, s }) => boxes[c].get(at(p, s)) ?? []), ends = own.flatMap(box => [box.x, box.x + box.wide]), y0 = Math.min(middle(p) - thick / 2, ...own.map(({ y }) => y)), y1 = Math.max(middle(p) + thick / 2, ...own.map(({ y, high }) => y + high))
    const band = rounded(row, 6), box = own.length ? { x: Math.min(...ends), y: y0, wide: Math.max(...ends) - Math.min(...ends), high: y1 - y0 } : { x: x(0), y: y0, wide: 12, high: y1 - y0 }, inBars = ends.length ? (px: number) => px > Math.min(...ends) - 4 && px < Math.max(...ends) + 4 : () => false
    const line: Spot = { key: place.key || 'all', ...meant(place, saying), box, hit: row, place: [0, p], under: band, far: px => (series.length > 1 && inBars(px) ? 30 : 0) }
    if (series.length === 1) return [line]
    return [...series.flatMap(({ one, c, s }, i): Spot[] => {
      const box = boxes[c].get(at(p, s))
      if (!box || saying.tip.parts.every(({ key }) => key !== one.key)) return []
      return [{ key: `${place.key}\u0001${one.key}`, ...meant(place, saying, one), box, hit: row, place: [i + 1, p], under: band, over: [ringOf(box, cuts[c].mark === 'dot')] }]
    }), line]
  })
  const joinedUp = whole.places.find(({ rest }) => rest)?.rest ?? 0, count = whole.places.length - (joinedUp ? 1 : 0) + joinedUp + (given.isRanked ? 0 : whole.left.length)
  return {
    // Below the last bar there is only the room of the card. When something happens goes from left to right, how long it takes does not.
    isTimed: field.kind === 'time', high: isMany ? tall + 5 + LINE : tall - (isBeside || !named ? 3 : look.touch ? 14 : 12), rules, sheets: crossed(frame, sheets, crossing, true), words, spots,
    keys: [...keysOf(frame, new Set()), ...(over ? refs.map((ref): Key => (isBeside || !named ? refKey(ref) : { ...refKey(ref), look: 'tick', color: INK })) : [])], more: count > places.length ? count : undefined, reach: small ? [[longestOf(full)], [ownRoom]] : undefined
  }
}
